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
const C = {};
for (const [name, args] of [['askItems', 'clips, marks, gOf'], ['marksStep', 'marks, step, back'], ['askStarts', 'ctx, items']]) {
  const body = extractMethod(src, name, 'static ' + name + '(' + args + ') {').replace(/^static /, 'function ');
  C[name] = new Function('Component', 'return ' + body)(C);
}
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

test('a narrowed grid is the Sort step’s alone; a phrase with marks and looks is one undo step', () => {
  assert.match(src, /V = st\.step === 'skim' && st\.askView && st\.askView\.length \? new Set\(st\.askView\) : null/, 'Export and the other steps read the whole shoot');
  assert.match(src, /if \(step\.k === 'ask'\) \{ \(back \? step\.parts\.slice\(\)\.reverse\(\) : step\.parts\)\.forEach\(x => this\.apply\(x, back\)\)/);
  assert.match(src, /askView:null, askDone:null, hv:null, ready:true/, 'a shoot opens with the whole grid');
  const bar = src.indexOf('data-lumina="ask-bar"'), kb = src.indexOf('<div data-lumina="keybar"'), lc = src.indexOf('<div data-lumina="look-controls"');
  assert.ok(bar > lc && bar < kb, 'the pill rests in the header, not in the key bar the minimal page hides');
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
