// The ask line in the Skim page (Debug): the page's clips as the records LuminaAsk.surface('skim') reads, and the one
// undo step a phrase's marks make. askItems and marksStep are read out of the page the way skim-marking.test.mjs
// reads markStep; the reading itself is design/handoff/lumina-cull/lumina-ask-skim.test.mjs.
//
//   node --test Tests/web/skim-ask.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { PAGE, extractMethod } from './skim-export.mjs';

const PAGE_PATH = typeof PAGE === 'string' ? PAGE : fileURLToPath(PAGE), src = fs.readFileSync(PAGE_PATH, 'utf8'), DIR = path.dirname(PAGE_PATH);
const C = {ACC:{short:2, dark:-3, crush:50, blur:0.15}};
for (const [name, args] of [['accidental', 'c'], ['askItems', 'clips, marks, gOf, by'], ['marksStep', 'marks, step, back'], ['askStarts', 'ctx, items'], ['tvSecs', 'secs, all'], ['tvStep', 'a, all'], ['tvRule', 'ids, N, runs, screen'], ['tvTurn', 'v'], ['tvSay', 's']]) {
  const body = extractMethod(src, name, 'static ' + name + '(' + args + ') {').replace(/^static /, 'function ');
  C[name] = new Function('Component', 'return ' + body)(C);
}
C.TV_OPP = new Function('return ' + src.match(/static TV_OPP = (\{[^}]*\});/)[1])();
const A = createRequire(import.meta.url)(path.join(DIR, '../lumina-cull/lumina-ask.js')).surface('skim');
// the page's own sample shoot (FX5: 24p, 60p and 120p clips, S-Log3)
const win = {}; vm.runInNewContext(fs.readFileSync(path.join(DIR, 'lumina-video-data-mvp.js'), 'utf8'), {window:win, Date, Math, String});
const V = win.LuminaVideo, clips = V.clips;

test('a clip becomes a record with its measures, and none before its facts are ready', () => {
  const c = {id:'a', t:'2026-07-14T16:20:00', dur:12, fps:59.94, w:3840, h:2160, profile:{gamma:'S-Log3'}, facts:{state:'ready', ev:-1.2, crush:7, sharp:0.2, motion:'shaky', shake:{clip:0.8, worst:1.1, pan:12}, bump:3}};
  const p = {id:'b', t:'2026-07-14T16:21:00', dur:4, fps:23.976, w:1080, h:1920, profile:{gamma:null}, facts:{state:'pending', ev:0, crush:0, sharp:0}};
  const [a, b] = C.askItems([c, p], {a:'cut'}, {a:0, b:1});
  assert.deepEqual({mark:a.mark, measured:a.measured, sharp:a.sharp, ev:a.ev, crush:a.crush, motion:a.motion, bump:a.bump, tall:a.tall, gamma:a.gamma, chapter:a.chapter},
    {mark:'cut', measured:true, sharp:0.2, ev:-1.2, crush:7, motion:'shake', bump:true, tall:false, gamma:'S-Log3', chapter:0});
  assert.deepEqual({mark:b.mark, measured:b.measured, sharp:b.sharp, ev:b.ev, motion:b.motion, bump:b.bump, tall:b.tall, gamma:b.gamma}, {mark:null, measured:null, sharp:null, ev:null, motion:null, bump:false, tall:true, gamma:null});
  assert.equal(a.date, new Date(2026, 6, 14, 16, 20).getTime());
  const X = A.context([a, b], {rate:23.976});
  assert.deepEqual(A.resolve(A.parse('soft', X).st, [a, b], X).ids, ['a'], 'a clip not measured yet is never soft');
});

test('the sample shoot reads: rates, sizes, lengths', () => {
  const items = C.askItems(clips, {}, {}), X = A.context(items, {rate:V.shoot.rate});
  const n = q => A.resolve(A.parse(q, X).st, items, X).ids.length;
  assert.equal(n('120fps'), clips.filter(c => c.fps === 120).length);
  assert.equal(n('60p'), clips.filter(c => c.fps === 60).length);
  assert.ok(n('120fps') > 0 && n('60p') > 0);
  assert.equal(n('slow motion'), clips.filter(c => c.fps >= V.shoot.rate * 1.9).length);
  assert.equal(n('over 10s') + n('under 10s') + clips.filter(c => c.dur === 10).length, clips.length);
  assert.equal(n('s-log3'), clips.filter(c => c.profile && c.profile.gamma === 'S-Log3').length);
});

test('a phrase’s marks are one step, undone to what each clip had', () => {
  const marks = {[clips[0].id]:'keep'}, items = C.askItems(clips, marks, {}), X = A.context(items, {rate:V.shoot.rate});
  const p = A.chain('cut the 120fps ones, keep the rest', items, X).plan; assert.ok(p.ok, p.why);
  const M = p.ops.filter(o => o.op === 'markAs'), prev = {}, next = {}, ids = [];
  M.forEach(o => o.ids.forEach(id => { prev[id] = marks[id] || null; next[id] = o.v || null; ids.push(id); }));
  const step = {k:'marks', ids, prev, next}, after = C.marksStep(marks, step, false);
  for (const c of clips) assert.equal(after[c.id], c.fps === 120 ? 'cut' : 'keep', c.name);
  assert.deepEqual(C.marksStep(after, step, true), marks, 'undo');
  assert.deepEqual(C.marksStep(marks, step, false), after, 'redo');
  // the plan's own undo says the same
  const back = {...after}; p.undo.filter(o => o.op === 'markAs').forEach(o => o.ids.forEach(id => { if (o.v) back[id] = o.v; else delete back[id]; }));
  assert.deepEqual(back, marks);
});

test('where an empty line may start: words the line reads, from what the shoot holds', () => {
  const items = C.askItems(clips, {[clips[0].id]:'keep'}, {}), X = A.context(items, {rate:V.shoot.rate}), L = C.askStarts(X, items);
  assert.ok(L.includes('undecided') && L.includes('kept'), 'marks in the shoot: undecided and kept are starts');
  assert.ok(!C.askStarts(X, C.askItems(clips, {}, {})).includes('kept'), 'no marks: no kept');
  for (const w of L) { const st = A.parse(w + ' ', X).st; assert.deepEqual(st.unknown, [], w); assert.ok(st.scope.length > 0, w + ' names clips'); }
  assert.equal(X.days > 1, L.includes('day 1'), 'days only when the shoot has more than one');
});

test('motion is not measured until the Mac answers: the line is told, and no start offers it', () => {
  assert.match(src, /noMotion:!items\.some\(it => it\.pan != null\)/);
  const items = C.askItems(clips, {}, {}), X = A.context(items, {rate:V.shoot.rate, noMotion:!items.some(it => it.pan != null)});
  assert.ok(items.every(it => it.shake == null), 'the sample shoot has no shake measure');
  assert.ok(!C.askStarts(X, items).some(w => /shak|pan|stead/.test(w)));
  for (const w of ['shaky', 'pans', 'steady']) { const p = A.chain(w, items, X).plan; assert.equal(p.ok, false, w); assert.match(p.why, /^motion is not measured yet/); }
});

test('a view is the Sort step’s alone; a phrase with marks and looks is one undo step', () => {
  assert.doesNotMatch(src, /askView/, 'no ask narrows the grid any more: a view arranges, it never hides');
  assert.match(src, /tvLay\(\) \{ const st = this\.state, S = st\.tvs; if \(!S \|\| !S\.length \|\| st\.step !== 'skim'\) return null;/, 'a view is the Sort step’s alone: Export and the other steps read the shoot in time order');
  assert.match(src, /if \(step\.k === 'ask'\) \{ \(back \? step\.parts\.slice\(\)\.reverse\(\) : step\.parts\)\.forEach\(x => this\.apply\(x, back\)\)/);
  assert.match(src, /tvs:\[\], askDone:null, hv:null, ready:true/, 'a shoot opens on the time grid');
  const bar = src.indexOf('data-lumina="ask-bar"'), kb = src.indexOf('<div data-lumina="keybar"'), lc = src.indexOf('<div data-lumina="look-controls"');
  const dk = src.indexOf('<div data-lumina="dock" ');
  assert.ok(bar > lc && bar < dk && dk < kb, 'the bar rests above the dock as Stills’ rests above its tray, not in the top bar and not in the key bar the minimal page hides');
  assert.match(src, /<div data-lumina="crumb" aria-label="Where you are"[^>]*>(?:(?!look-controls).)*data-lumina="ask-crumb"/s, 'the view’s crumbs are beside the shoot, before the top bar’s controls');
});

test('copy: what the line says of itself names measures, none of the banned words', () => {
  const a = src.indexOf('// ——— The ask line (Debug only)'), b = src.indexOf('// marks + undo'), t0 = src.indexOf('<sc-if value="{{ askOn }}"'), t1 = src.indexOf('</sc-if>\n\n', t0);
  const text = src.slice(a, b) + src.slice(t0, t1) + fs.readFileSync(path.join(DIR, '../lumina-cull/lumina-ask.js'), 'utf8').split('const SKIM={')[1].split(/\/\/ ---- (?:Edit|Export|one engine per surface)/)[0]; // Skim's table only: Edit has its own words (auto is Edit's verb)
  for (const w of ['AI', 'smart', 'intelligent', 'detects', 'understands', 'suggests', 'recommended', 'magic', 'learns', 'confidence', 'score']) assert.ok(!new RegExp('\\b' + w + '\\b').test(text), w);
  assert.ok(!/\bauto\b/i.test(text.replace(/autocomplete="off"|flex:[^;"]*auto|\bauto;|:auto\b|-webkit-appearance|overflow[^;"]*auto/g, '')), 'auto');
});

test('the line is Debug only: the page loads the script only when the host says so', () => {
  assert.match(src, /askLoad\(\) \{ try \{ if \(!window\.luminaAsk \|\| window\.LuminaAsk/);
  assert.ok(!/<script[^>]+lumina-ask\.js/.test(src), 'no script tag for lumina-ask.js in the page');
});

// P7.4: the video words. Each phrase is a visible, undoable step or a one-line decline; the bins come from the page's own rules.
test('the video words: under 2 seconds, slow-mo, dark from the afternoon, shaky, accidental, best take', () => {
  assert.match(src, /static ACC = \{short:2, dark:-3, crush:50, blur:0\.15\};/, 'the test mirrors the page\u2019s ACC');
  const mk = (id, t, dur, fps, f, over) => ({id, t, dur, fps, w:3840, h:2160, profile:{gamma:'S-Log3'}, facts:{state:'ready', ev:0, crush:1, sharp:0.8, ...f}, ...(over || {})});
  const clips = [mk('a', '2026-07-14T10:00:00', 1.5, 23.976, {}), mk('b', '2026-07-14T10:01:00', 9, 23.976, {}), mk('c', '2026-07-14T10:02:00', 6, 119.88, {}),
    mk('d', '2026-07-14T16:10:00', 8, 23.976, {ev:-1.6}), mk('e', '2026-07-14T16:12:00', 8, 23.976, {ev:-3.4}), mk('f', '2026-07-14T16:14:00', 8, 23.976, {sharp:0.5, motion:'shaky', shake:{clip:1.3, worst:2, pan:20}}),
    mk('g', '2026-07-14T16:20:00', 8, 23.976, {sharp:0.9}), mk('h', '2026-07-14T16:20:30', 8, 23.976, {sharp:0.6}), mk('i', '2026-07-14T17:00:00', 8, 23.976, {}, {facts:{state:'pending'}})];
  const by = {g:{k:1, n:2, best:true, bestId:'g', why:'sharpest'}, h:{k:2, n:2, best:false, bestId:'g', why:'sharpest'}};
  const items = C.askItems(clips, {}, {}, by);
  assert.deepEqual(items.map(it => it.accidental), ['under 2 s', false, false, false, 'dark', false, false, false, null], 'the bin\u2019s word, false once measured, null before');
  assert.deepEqual(items.map(it => it.take), [false, false, false, false, false, false, {k:1, n:2, best:true}, {k:2, n:2, best:false}, false]);
  const X = A.context(items, {rate:23.976, noMotion:!items.some(it => it.pan != null)}), run = q => A.chain(q, items, X).plan;
  const ops = q => { const p = run(q); assert.ok(p.ok, q + ': ' + p.why); return p.ops; };
  assert.deepEqual(ops('cut everything under 2 seconds'), [{op:'markAs', ids:['a'], v:'cut'}]);
  assert.deepEqual(ops('slow-mo only'), [{op:'narrow', ids:['c']}]);
  assert.deepEqual(ops('dark clips from the afternoon'), [{op:'narrow', ids:['d', 'e']}], 'a stop under, after 15:00');
  assert.deepEqual(ops('shaky ones'), [{op:'narrow', ids:['f']}]);
  assert.deepEqual(ops('cut the accidental ones'), [{op:'markAs', ids:['a', 'e'], v:'cut'}]);
  assert.deepEqual(ops('keep the best take of each'), [{op:'markAs', ids:['g'], v:'keep'}]);
  assert.deepEqual(ops('cut the other takes'), [{op:'markAs', ids:['h'], v:'cut'}]);
  assert.deepEqual(ops('takes'), [{op:'narrow', ids:['g', 'h']}]);
  { const p = run('cut the accidental ones'); assert.deepEqual(p.undo, [{op:'markAs', ids:['a', 'e'], v:null}]); assert.equal(p.report, 'accidental \u00b7 cut \u00b7 2 clips \u00b7 0:10'); }
  assert.match(A.glimpse(A.parse('accidental', X).st, items, X), /^accidental = under 2 s, dark .* or blurred on every frame read: \u2325C cuts them too/);
  assert.match(A.glimpse(A.parse('best take', X).st, items, X), /^best take = the sharpest of clips in a row that show the same view/);
  // the declines: no takes, nothing accidental, nothing measured yet
  const lone = C.askItems(clips.slice(1, 4), {}, {}, {}), XL = A.context(lone, {rate:23.976});
  assert.equal(A.chain('keep the best take of each', lone, XL).plan.why, 'no takes: no two clips in a row show the same view');
  assert.equal(A.chain('cut the accidental ones', lone, XL).plan.why, 'no clip looks accidental: none under 2 s, dark or blurred throughout');
  const raw = C.askItems([clips[8], {...clips[8], id:'j', t:'2026-07-14T17:01:00'}], {}, {}, {}), XR = A.context(raw, {rate:23.976});
  assert.equal(A.chain('cut the accidental ones', raw, XR).plan.why, 'brightness and sharpness has not been measured for these clips yet');
  assert.match(A.chain('shaky ones', raw, A.context(raw, {rate:23.976, noMotion:true})).plan.why, /^motion is not measured yet/);
  // the starts offer the bins, and "takes" is a word again ("long takes" is still a length)
  assert.ok(C.askStarts(X, items).includes('accidental') && C.askStarts(X, items).includes('best take'));
  assert.deepEqual(A.parse('long takes', X).st.scope, [{k:'dur', v:[60, 1e9], not:false}]);
  assert.deepEqual(A.parse('takes', X).st.unknown, []);
});

// ——— The views on the Sort grid (the fluid canvas): pure functions read out of the page
test('a view arranges every clip and hides none', () => {
  const all = ['a', 'b', 'c', 'd', 'e', 'f'];
  const v = C.tvStep({bands:[{name:'soft', ids:['d', 'b', 'zz']}], how:'split', label:'the soft ones', note:'2 clips · on top'}, all);
  assert.deepEqual(v.secs.map(s => [s.name, s.ids, !!s.quiet, !!s.rest]), [['soft', ['d', 'b'], false, false], ['the rest', ['a', 'c', 'e', 'f'], true, true]], 'what was asked on top in the order given, the rest below in time order; a clip that is not there is dropped');
  assert.deepEqual([...v.secs.flatMap(s => s.ids)].sort(), all, 'every clip is in the view, once');
  assert.deepEqual(v.found, ['d', 'b'], '"those" are the clips it found'); assert.equal(v.label, 'the soft ones'); assert.equal(v.how, 'split');
  // a clip two bands name goes to the first; an empty band goes; quiet bands are not what the view is about
  const g = C.tvStep({bands:[{name:'sharp', ids:['a', 'b']}, {name:'soft', ids:['b', 'c']}, {name:'none', ids:[]}, {name:'not measured yet', ids:['f'], quiet:true}], how:'group'}, all);
  assert.deepEqual(g.secs.map(s => [s.name, s.ids]), [['sharp', ['a', 'b']], ['soft', ['c']], ['not measured yet', ['f']], ['the rest', ['d', 'e']]]);
  assert.deepEqual(g.found, ['a', 'b', 'c']);
  // an order over every clip is about every clip: "those" is not all of them
  const r = C.tvStep({bands:[{name:'longest first', ids:['f', 'e', 'd', 'c', 'b', 'a']}], how:'rank'}, all);
  assert.equal(r.secs.length, 1, 'no rest when every clip is ranked'); assert.equal(r.found, null);
  assert.equal(C.tvStep({bands:[{name:'x', ids:['zz']}], how:'split'}, all), null, 'no clip that is there: no view');
  assert.equal(C.tvStep({bands:[], how:'mark'}, all), null);
});

test('outlined: the grid stays as it is', () => {
  const v = C.tvStep({bands:[{name:'soft', ids:['d', 'b', 'd', 'zz']}], how:'mark', label:'where are the soft ones'}, ['a', 'b', 'c', 'd']);
  assert.equal(v.secs, null, 'no sections: the time grid under it'); assert.deepEqual(v.hl, ['d', 'b']); assert.deepEqual(v.found, ['d', 'b']);
});

test('a view follows the shoot: a clip gone is dropped, a clip read in since joins the rest', () => {
  const v = C.tvStep({bands:[{name:'soft', ids:['b', 'd']}], how:'split'}, ['a', 'b', 'c', 'd']);
  assert.deepEqual(C.tvSecs(v.secs, ['a', 'b', 'c', 'e']).map(s => [s.name, s.ids]), [['soft', ['b']], ['the rest', ['a', 'c', 'e']]]);
  assert.deepEqual(C.tvSecs(v.secs, ['a', 'c']).map(s => [s.name, s.ids]), [['the rest', ['a', 'c']]], 'a section left empty goes');
  const r = C.tvStep({bands:[{name:'longest first', ids:['c', 'b', 'a']}], how:'rank'}, ['a', 'b', 'c']);
  assert.deepEqual(C.tvSecs(r.secs, ['a', 'b', 'c', 'd']).map(s => [s.name, s.ids, !!s.rest]), [['longest first', ['c', 'b', 'a'], false], ['the rest', ['d'], true]], 'a ranked shoot gets a rest only when a clip arrives');
});

test('on top or outlined, when the words did not say (the rule Photos has)', () => {
  const ids = n => Array.from({length:n}, (_, i) => 'c' + i), runs = (N, per) => { const all = ids(N), R = []; for (let i = 0; i < N; i += per) R.push(all.slice(i, i + per)); return R; };
  assert.deepEqual(C.tvRule([], 100, runs(100, 10), 12), {kind:'none', rule:2});
  assert.deepEqual(C.tvRule(ids(12), 100, runs(100, 10), 12), {kind:'mark', rule:3}, 'no more than a screen of them: outlined in place');
  assert.deepEqual(C.tvRule(ids(90), 100, runs(100, 10), 12), {kind:'mark', rule:4}, 'nearly every clip: outlined');
  // 2 in each of 10 runs of 10: all over the place
  const spread = runs(100, 10).flatMap(r => r.slice(0, 2));
  assert.deepEqual(C.tvRule(spread, 100, runs(100, 10), 12), {kind:'mark', rule:5}, 'a few in most runs: outlined');
  assert.deepEqual(C.tvRule(ids(30), 100, runs(100, 10), 12), {kind:'split', rule:6}, 'three whole runs: on top');
  assert.deepEqual(C.tvRule(ids(13), 100, [], 12), {kind:'split', rule:6});
});

test('the other way round', () => {
  const all = ['a', 'b', 'c', 'd'], r = C.tvStep({bands:[{name:'longest first', ids:['c', 'a']}], how:'rank'}, all), t = C.tvTurn(r);
  assert.deepEqual(t.secs.map(s => s.ids), [['a', 'c'], ['b', 'd']], 'an order is reversed inside its band; the rest stays last and in time order'); assert.equal(t.turned, true);
  assert.deepEqual(C.tvTurn(t).secs.map(s => s.ids), r.secs.map(s => s.ids), 'twice is the view as it was');
  const g = C.tvTurn(C.tvStep({bands:[{name:'day 1', ids:['a', 'b']}, {name:'day 2', ids:['c']}], how:'group'}, all));
  assert.deepEqual(g.secs.map(s => s.name), ['day 2', 'day 1', 'the rest'], 'groups come in the reverse order');
  assert.equal(C.tvTurn(C.tvStep({bands:[{name:'x', ids:['a']}], how:'mark'}, all)), null, 'outlines have no order to turn');
  // every clip ranked: the title says the order it is in now (the live pass, 2026-12-07: "flip it" left "longest first" over the shortest)
  const w = C.tvStep({bands:[{name:'the longest ones first', read:'longest first', ids:['c', 'a', 'd', 'b']}], how:'rank', label:'the longest ones first', note:'longest first'}, all), wt = C.tvTurn(w);
  assert.deepEqual([wt.label, wt.note, wt.secs[0].name, wt.secs[0].read, wt.secs[0].ids.join('')], ['the shortest ones first', 'shortest first', 'the shortest ones first', 'shortest first', 'bdac']);
  assert.deepEqual([C.tvTurn(wt).label, C.tvTurn(wt).secs[0].read], [w.label, w.secs[0].read], 'and back');
  for (const [x, y] of [['sharpest', 'softest'], ['newest', 'oldest'], ['brightest', 'darkest'], ['shakiest', 'steadiest'], ['biggest', 'smallest']]) { assert.equal(C.tvSay(x + ' first'), y + ' first'); assert.equal(C.tvSay(y + ' first'), x + ' first'); }
  // a part of the shoot keeps its name (the 2 longest are still the 2 longest): its line says it is turned
  assert.deepEqual([t.label, t.secs[0].name, t.secs[0].read, C.tvTurn(t).secs[0].read], [r.label, 'longest first', 'the other way round', ''], 'a band with a rest under it keeps its name');
  const sp = C.tvTurn(C.tvStep({bands:[{name:'short ones on top', read:'under 5 s', ids:['a', 'b']}], how:'split', label:'short ones on top'}, all));
  assert.deepEqual([sp.label, sp.secs[0].name, sp.secs[0].read, C.tvTurn(sp).secs[0].read], ['short ones on top', 'short ones on top', 'under 5 s · the other way round', 'under 5 s']);
});

test('the line completes nothing and never asks back', () => {
  const a = src.indexOf('<div data-lumina="ask" role="dialog"'), b = src.indexOf('</sc-if>', src.indexOf('data-lumina="ask-why"', a)); assert.ok(a > 0 && b > a);
  const card = src.slice(a, b);
  for (const part of ['ask-ghost', 'ask-paint', 'ask-next', 'ask-word', 'ask-near', 'ask-keys', 'data-kbd']) assert.ok(!card.includes(part), 'the card has no ' + part);
  assert.match(card, /<textarea[^>]*data-lumina="ask-q"[^>]*spellcheck="false"/, 'one plain field, no spelling marks');
  assert.match(card, /autocomplete="off" autocorrect="off" autocapitalize="off"/);
  assert.match(card, /color:#EFECE6;caret-color:#FFD27A/, 'his words are shown as typed, in one colour');
  const k = extractMethod(src, 'askKey', 'askKey(e) {');
  assert.match(k, /if \(k === 'Tab'\) \{ e\.preventDefault\(\); return true; \}/, 'tab completes nothing');
  assert.doesNotMatch(k, /ArrowRight|ghost|suggest|askSet\(sg/, '→ takes no ghost, nothing is taken for him');
  for (const gone of ['A.complete', 'A.paint', 'A.suggest', 'is not a word', 'say who first', 'say which clips']) assert.ok(!src.slice(src.indexOf('  askLoad() {'), src.indexOf('  // marks + undo')).includes(gone), 'the page no longer has: ' + gone);
});

test('the size goes into the record (biggest first)', () => {
  const [a] = C.askItems([{id:'a', t:'2026-07-14T16:20:00', dur:12, bytes:123456}], {}, {});
  assert.equal(a.bytes, 123456); assert.equal(C.askItems([{id:'b', t:'2026-07-14T16:20:00'}], {}, {})[0].bytes, null);
});
