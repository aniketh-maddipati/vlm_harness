// The intervals of capture time the ask line groups clips by (a minute unless it says otherwise). The functions are read
// out of the page the way skim-grid.test.mjs does. The grid's own time axis: skim-flow.test.mjs, skim-sort-browser.mjs.
//
//   node --test Tests/web/skim-time.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE, extractMethod } from './skim-export.mjs';

const src = fs.readFileSync(PAGE, 'utf8');
const C = {};
for (const f of ['TI', 'TI_DEF']) {
  const m = src.match(new RegExp('\\n  static ' + f + ' = ([^;]*);'));
  assert.ok(m, 'in the page: ' + f); C[f] = new Function('return ' + m[1])();
}
for (const name of ['tiWord', 'tiSec', 'tiCuts']) {
  const m = src.match(new RegExp('\\n  static ' + name + '\\(([^)]*)\\) \\{'));
  assert.ok(m, 'in the page: ' + name);
  C[name] = new Function('Component', 'return ' + extractMethod(src, name, 'static ' + name + '(' + m[1] + ') {').replace(/^static /, 'function '))(C);
}
const runs = (ts, iv) => { const cuts = C.tiCuts(ts, iv), out = []; let a = 0; for (const i of [...cuts, ts.length - 1]) { out.push(ts.slice(a, i + 1).length); a = i + 1; } return out; };
const at = s => C.tiSec('2026-10-08T' + s);

test('the intervals: a minute by default, each longer than the one before', () => {
  assert.equal(C.TI[C.TI_DEF][0], 60);
  for (let i = 1; i < C.TI.length; i++) { assert.ok(C.TI[i][0] > C.TI[i - 1][0], 'longer at ' + i); }
  assert.deepEqual(C.TI.map(([s]) => C.tiWord(s)), ['5 s', '10 s', '30 s', '1 min', '2 min', '5 min', '10 min', '30 min', '1 h', '3 h', 'day']);
});

test('capture time reads as written, no zone; unreadable is NaN', () => {
  assert.equal(C.tiSec('2026-10-08T14:03:20') - C.tiSec('2026-10-08T14:03:00'), 20);
  assert.equal(C.tiSec('2026-10-08T14:03:20.500+02:00'), C.tiSec('2026-10-08T14:03:20'));
  assert.equal(C.tiSec('2026-10-08T00:00:00') % 86400, 0, 'a day starts at midnight on the camera clock');
  assert.ok(Number.isNaN(C.tiSec('')) && Number.isNaN(C.tiSec(null)) && Number.isNaN(C.tiSec('nonsense')));
});

test('grouping: clips that start in the same interval share a run, every clip in exactly one run, in capture order', () => {
  const ts = ['14:03:01', '14:03:20', '14:03:59', '14:04:00', '14:04:30', '14:07:10', '14:07:11', '15:00:00'].map(at);
  assert.deepEqual(runs(ts, 60), [3, 2, 2, 1]);
  assert.deepEqual(runs(ts, 30), [2, 1, 1, 1, 2, 1]);
  assert.deepEqual(runs(ts, 300), [5, 2, 1]);
  assert.deepEqual(runs(ts, 3600), [7, 1]);
  assert.deepEqual(runs(ts, 86400), [8]);
  assert.deepEqual(C.tiCuts([], 60), []); assert.deepEqual(C.tiCuts([at('10:00:00')], 60), []);
  // every interval: runs cover every clip once, and a longer interval never splits what a shorter one joined
  const rnd = Array.from({length:300}, (_, i) => at('08:00:00') + i * 17 + (i % 7) * 40 + (i % 50 === 0 ? 3600 : 0)).sort((a, b) => a - b);
  let prev = null;
  for (const [iv] of C.TI) {
    const cuts = C.tiCuts(rnd, iv); assert.equal(runs(rnd, iv).reduce((a, b) => a + b, 0), rnd.length);
    if (prev && iv % prev.iv === 0) for (const c of cuts) assert.ok(prev.cuts.includes(c), 'nested at ' + iv);
    prev = {iv, cuts};
  }
});

test('grouping: a clip whose time can’t be read stays with the clip before it', () => {
  const ts = [at('14:03:01'), NaN, at('14:04:10'), NaN, NaN, at('14:04:50'), at('14:05:00')];
  assert.deepEqual(C.tiCuts(ts, 60), [1, 5]);
  assert.deepEqual(C.tiCuts([NaN, NaN, at('14:00:00')], 60), [], 'leading unknown times join the first run');
});

test('motion: tiles glide to their new places on the one spring; a pinch let go eases into place', () => {
  assert.match(src, /if \(Component\.TV_MOTION\) this\.tvLand\(flip, true\)/, 'under a pinch too: the other clips slide when the rows change size (skim-pinch-browser.mjs)');
  assert.match(src, /if \(!now && M && !M\.reduced\(\) && Math\.abs\(s - 1\) > 0\.004\)/, 'let go, it eases into place as in Photos; at once with Reduce Motion');
});


test('the page: scenes by the longest pauses in full rows, − / = and a pinch for size, plain buttons throughout', () => {
  assert.match(src, /scnCuts\(\) \{ return \(this\.gapsSorted \|\| \[\]\)\.slice\(0, this\.scnN\(\)\)/);
  assert.match(src, /Component\.juPinch\(/);
  const a = src.indexOf('<sc-if value="{{ lvF }}"'), b = src.indexOf('<sc-if value="{{ lv0 }}"'), tpl = src.slice(a, b);
  for (const part of ['data-lumina="time-rail"', 'data-lumina="rail-tick"', 'data-lumina="rail-now"', 'data-lumina="time-mark"', 'data-lumina="stack-tray"']) assert.ok(tpl.includes(part), part);
  assert.ok(!tpl.includes('fold-strip') && !tpl.includes('zoom-levels') && !tpl.includes('time-rod'), 'no size menu, no rod');
  const lc = src.slice(src.indexOf('data-lumina="look-controls"'), src.indexOf('<sc-if value="{{ dbgOn }}"'));
  assert.match(lc, /data-lumina="preview" role="switch"/, 'the Rec.709 toggle is in the top bar');
  for (const gone of ['profile-answer', 'data-lumina="profiles"', 'profile-card', 'preview-line']) assert.ok(!src.includes(gone), 'no profile picker: ' + gone);
  assert.doesNotMatch(src, /role="button"/, 'every clickable is a real <button>, not a div or span with a role');
});
