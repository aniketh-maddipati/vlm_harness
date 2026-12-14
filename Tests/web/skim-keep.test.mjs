// The Mac app's reload in place (LOCAL-CHANGES 257): keepTake and keepApply, read out of the page itself and run on a
// stand-in for the page. The kept shoot is by clip (name and time), so it lands on the same clips after a new read.
//
//   node --test Tests/web/skim-keep.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE, extractMethod } from './skim-export.mjs';

const src = fs.readFileSync(PAGE, 'utf8');
const method = (name, head) => new Function('return function ' + extractMethod(src, name, head))();
const keepTake = method('keepTake', 'keepTake(any) {'), keepApply = method('keepApply', 'keepApply() {'), keepReopen = method('keepReopen', 'keepReopen(kept) {');
const tabKeepSave = method('tabKeepSave', 'tabKeepSave() {'), tabKeepLoad = method('tabKeepLoad', 'tabKeepLoad() {'), tabKeepDrop = method('tabKeepDrop', 'tabKeepDrop() {'), resumeDrop = method('resumeDrop', 'resumeDrop() {');
// the stand-ins the tab keep reaches: the page's class constant and the tab's storage
globalThis.window = globalThis.window || {};
globalThis.Component = {TAB_KEEP:'lumina-skim-tab:keep', resumeGap:new Function('return function ' + extractMethod(src, 'resumeGap', 'static resumeGap(keys, found) {').replace(/^static /, ''))()};
// the cut statement's lanes ride with the kept shoot (2026-12-04): cutOut / cutIn and the sids they keep
const stat = name => new Function('return function ' + extractMethod(src, name, 'static ' + name + '(').replace(/^static /, ''))();
['cutSid', 'cutSids', 'cutOut', 'cutIn', 'songIn'].forEach(n => { globalThis.Component[n] = stat(n); });
const tab = new Map(); globalThis.sessionStorage = {getItem:k => tab.has(k) ? tab.get(k) : null, setItem:(k, v) => tab.set(k, String(v)), removeItem:k => tab.delete(k)};
const clipKey = c => (c.name || '').toUpperCase() + '@' + (c.t || '').slice(0, 19);

const page = (ids, state = {}) => {
  const clips = ids.map((id, i) => ({id, name:'C000' + i + '.MP4', t:'2026-10-0' + (i + 1) + 'T10:00:00'}));
  const byId = {}; clips.forEach(c => { byId[c.id] = c; });
  return {d:{shoot:{real:true, name:'Day 1'}, clips}, byId, clipKey, keepTake, keepApply, keepReopen, outOwn() {}, tabKeepSave, tabKeepLoad, tabKeepDrop, resumeDrop, hostStore:() => null, flash(t) { this.flashed = t; }, plural:(n, w) => n + ' ' + w + (n === 1 ? '' : 's'),
    state:{marks:{}, dis:{}, cuts:null, nCut:3, cur:ids[0], step:'skim', lv:0, gi:0, zl:3, ex:{event:'', kw:'maybe'}, ...state},
    setState(o, cb) { Object.assign(this.state, o); if (cb) cb(); }};
};

test('marks and view come back on the same clips under new ids', () => {
  const a = page(['F0001', 'F0002', 'F0003'], {marks:{F0002:'keep', F0003:'cut'}, dis:{F0001:['scene']}, cuts:['F0003'], cur:'F0002', step:'export', lv:2, gi:1, zl:5, ex:{event:'Wedding', kw:'maybe'}});
  a.d.shoot.name = 'Renamed'; a.userCut = true;
  const kept = a.keepTake();
  // the reload reads the clips again in another order: other ids
  const b = page(['F0003', 'F0001', 'F0002']); b.d.clips = [a.d.clips[2], a.d.clips[0], a.d.clips[1]].map((c, i) => ({...c, id:['F0003', 'F0001', 'F0002'][i]}));
  b.d.clips.forEach(c => { b.byId[c.id] = c; });
  const fileEl = {clicks:0, click() { this.clicks++; }}; b.fileEl = fileEl;
  assert.equal(b.keepReopen(kept), true); assert.equal(fileEl.clicks, 1); assert.equal(b.keepAt, 'opening');
  b.hostStore = () => ({});   // the app's ⌘R: the step it was on stays
  b.keepApply();
  const id = name => b.d.clips.find(c => c.name === name).id;
  assert.deepEqual(b.state.marks, {[id('C0001.MP4')]:'keep', [id('C0002.MP4')]:'cut'});
  assert.deepEqual(b.state.dis, {[id('C0000.MP4')]:['scene']});
  assert.deepEqual(b.state.cuts, [id('C0002.MP4')]);
  assert.equal(b.state.cur, id('C0001.MP4'));
  assert.equal(b.state.step, 'export'); assert.equal(b.state.lv, 2); assert.equal(b.state.gi, 1); assert.equal(b.state.zl, 5);
  assert.equal(b.state.ex.event, 'Wedding'); assert.equal(b.d.shoot.name, 'Renamed'); assert.equal(b.userCut, true);
  assert.equal(b.keepAt, 'done'); assert.equal(b.kept, null);
});

test('a clip that is gone takes its marks with it', () => {
  const a = page(['F0001', 'F0002'], {marks:{F0001:'keep', F0002:'keep'}, cur:'F0002'});
  const b = page(['F0001']); b.fileEl = {click() {}}; b.keepReopen(a.keepTake()); b.keepApply();
  assert.deepEqual(b.state.marks, {F0001:'keep'}); assert.equal(b.state.cur, 'F0001');
});

test('nothing is kept from the sample shoot or an empty page', () => {
  const s = page(['A']); s.d.shoot.real = false; assert.equal(s.keepTake(), null);
  const e = page([]); assert.equal(e.keepTake(), null);
  const r = page(['A']); r.fileEl = {click() { throw new Error('no'); }};
  assert.equal(r.keepReopen(null), false); assert.equal(r.keepAt, 'done');
});

test('the page offers the hook and applies it after the reopened clips are listed', () => {
  assert.match(src, /window\.luminaSkimKeep = \{take:/);
  assert.match(src, /this\.loadData\(d, 'skim'\);[^\n]*\n    if \(this\.kept\) this\.keepApply\(\);/);
  assert.match(src, /if \(!vids\.length\) \{ if \(!this\.state\.resume\) this\.kept = null; this\.keepAt = 'done';/);
});

test('a reload while the last one is coming back keeps the shoot as it was kept', () => {
  const a = page(['F0001'], {marks:{F0001:'keep'}});
  const b = page([]); b.fileEl = {click() {}}; b.keepReopen(a.keepTake());
  assert.deepEqual(JSON.parse(b.keepTake()).marks, {'C0000.MP4@2026-10-01T10:00:00':'keep'});
});

test('dropped clips are not reloaded', () => {
  const a = page(['F0001'], {marks:{F0001:'keep'}}); a.picked = false;
  assert.deepEqual(JSON.parse(a.keepTake()), {dropped:true});
  assert.match(src, /this\.picked = !!this\.pickNext;/);
  assert.match(src, /this\.pickNext = true; this\.importFiles\(fs\);/);
  assert.match(src, /dropHot:false\}\); this\.pickNext = false;/);
});

// Safari (LOCAL-CHANGES 266): the tab keeps the shoot across a reload; choosing the same folder brings the marks back.
test('Safari: a reload keeps the marks for the tab and the same folder brings them back', () => {
  tab.clear();
  const a = page(['F0001', 'F0002'], {marks:{F0002:'keep'}, cur:'F0002', lv:2}); a.picked = false;
  assert.equal(a.tabKeepSave(), true);
  const b = page([]); b.tabKeepLoad();
  assert.deepEqual(b.state.resume, {name:'Day 1', n:2, marks:1});
  // the folder chosen again: the same clips, new ids
  b.d.clips = a.d.clips.map((c, i) => ({...c, id:'G' + i})); b.keepApply();
  assert.deepEqual(b.state.marks, {G1:'keep'}); assert.equal(b.state.cur, 'G1'); assert.equal(b.state.lv, 2);
  assert.equal(b.state.resume, null); assert.equal(sessionStorage.getItem('lumina-skim-tab:keep'), null);
  assert.equal(b.flashed, 'Picked up where you were · 2 clips');
});

test('Safari: another folder opens as it is, and Start fresh forgets', () => {
  tab.clear();
  const a = page(['F0001'], {marks:{F0001:'keep'}}); a.tabKeepSave();
  const b = page([]); b.tabKeepLoad(); b.d.clips = [{id:'X', name:'OTHER.MP4', t:'2026-01-01T00:00:00'}]; b.d.shoot.name = 'Other';
  b.keepApply();
  assert.deepEqual(b.state.marks, {}); assert.equal(b.d.shoot.name, 'Other'); assert.equal(b.state.step, 'skim');
  a.tabKeepSave(); const c = page([]); c.tabKeepLoad(); assert.ok(c.kept); c.resumeDrop();
  assert.equal(c.kept, null); assert.equal(c.state.resume, null); assert.equal(sessionStorage.getItem('lumina-skim-tab:keep'), null);
});

test('Safari: the app keeps nothing in the tab (it reopens the clips itself)', () => {
  tab.clear();
  const a = page(['F0001'], {marks:{F0001:'keep'}}); a.hostStore = () => ({});
  assert.equal(a.tabKeepSave(), false); assert.equal(tab.size, 0);
  assert.match(src, /window\.addEventListener\('pagehide', this\._ph\)/);
  assert.match(src, /this\.calibrate\(\); this\.tabKeepLoad\(\);/);
});

// The web preview's stale-build notice (LOCAL-CHANGES 270): version.txt's first word against the page's own build.
test('the web preview notices a newer build, and only the web preview asks', () => {
  const staleOf = new Function('return function ' + extractMethod(src, 'staleOf', 'static staleOf(text, build) {').replace(/^static /, ''))();
  assert.equal(staleOf('e8c2499 2026-10-14T04:20:00Z\n', 'e8c2499'), null);
  assert.equal(staleOf('a1b2c3d 2026-10-14T04:20:00Z\n', 'e8c2499'), 'a1b2c3d');
  assert.equal(staleOf('<!doctype html>', 'e8c2499'), null);
  assert.equal(staleOf('', 'e8c2499'), null); assert.equal(staleOf('a1b2c3d', ''), null);
  assert.match(src, /if \(!window\.luminaPreview \|\| !build \|\| !\/\^https\?:\$\/\.test\(location\.protocol\)/);
  assert.match(src, /staleGo\(\) \{ if \(this\.hasShoot\(\)\) this\.tabKeepSave\(\);/);
});

// Resume in Safari (LOCAL-CHANGES 276): only the kept shoot's clips from the folder chosen, and what did not come back.
test('Resume takes only the kept clips from a larger folder, and names the missing ones', () => {
  const pick = new Function('return function ' + extractMethod(src, 'resumePick', 'static resumePick(vids, keys) {').replace(/^static /, ''))();
  const gap = new Function('return function ' + extractMethod(src, 'resumeGap', 'static resumeGap(keys, found) {').replace(/^static /, ''))();
  const keys = ['C0001.MP4@2026-10-01T10:00:00', 'C0002.MP4@2026-10-01T10:05:00', 'C0003.MP4@2026-10-01T10:09:00'];
  const vids = [{name:'C0001.MP4'}, {name:'c0002.mp4'}, {name:'OTHER.MOV'}, {name:'C0009.MP4'}];
  assert.deepEqual(pick(vids, keys).map(f => f.name), ['C0001.MP4', 'c0002.mp4']);
  assert.deepEqual(pick(vids, []), []); assert.deepEqual(pick(vids, undefined), []);
  const g = gap(keys, {[keys[0]]:'F0001', [keys[1]]:'F0002'});
  assert.deepEqual(g, {n:3, found:2, missing:[{name:'C0003.MP4', t:'2026-10-01T10:09:00'}]});
  assert.match(src, /if \(this\.kept && this\.state\.resume && !adding\) \{ const hit = Component\.resumePick\(vids, this\.kept\.ks \|\| this\.kept\.files\); if \(hit\.length\) vids = hit; \}/);
});

// LOCAL-CHANGES 288: the app's last shoot is offered on Open; Resume answers the file input with its places (no Finder),
// Add clips does the same and then opens Add clips' panel.
test('the app offers its last shoot; Resume and Add clips reopen it with no Finder, and Add clips then asks for more', () => {
  const keepOffer = method('keepOffer', 'keepOffer(kept) {');
  const arrow = name => new Function('return function () ' + src.match(new RegExp('\\n  ' + name + ' = \\(\\) => (\\{[^\\n]*\\});\\n'))[1])();
  const resumeGo = arrow('resumeGo'), resumeAdd = arrow('resumeAdd');
  const a = page(['F0001', 'F0002'], {marks:{F0002:'keep'}, step:'export'}), kept = a.keepTake();
  const b = page([]); b.d = null; b.hasShoot = () => false; b.keepOffer = keepOffer; b.resumeGo = resumeGo; b.resumeAdd = resumeAdd;
  const fileEl = {clicks:0, click() { this.clicks++; }}; b.fileEl = fileEl; let picked = 0; b.pickFolder = () => { picked++; };
  assert.equal(b.keepOffer(kept), true); assert.deepEqual(b.state.resume, {name:'Day 1', n:2, marks:1, host:true}); assert.equal(b.kept.offered, true);
  window.luminaSkimResuming = false; b.resumeGo();
  assert.equal(fileEl.clicks, 1); assert.equal(picked, 0, 'no Finder'); assert.equal(window.luminaSkimResuming, true); assert.equal(b.keepAt, 'opening');
  // the app answers with the same clips: they are read again, then put back, and Add clips' panel is asked for
  window.luminaSkimResuming = false; b.resumeAdd(); assert.equal(fileEl.clicks, 2); assert.equal(picked, 0); assert.equal(b.addAfter, true);
  b.d = {shoot:{real:true, name:'x'}, clips:a.d.clips.map(c => ({...c}))}; let steps = [], adds = 0; b.setStep = s => steps.push(s); b.addClips = () => adds++;
  b.hostStore = () => ({}); b.keepApply();
  assert.deepEqual(b.state.marks, {F0002:'keep'}); assert.match(b.flashed, /Picked up where you were · 2 clips/); assert.deepEqual(steps, ['skim']);
  return new Promise(r => setTimeout(() => { assert.equal(adds, 1); r(); }, 5));
});

test('in Safari the card says both open Finder once, and Add clips does not narrow what was chosen', () => {
  assert.match(src, /const adding = this\.addPick && vids\.length; this\.addPick = false; this\.addKeep = !!adding;/);
  assert.match(src, /const kept = this\.addKeep \? null : this\.keptOnly\(vids, metas\); this\.addKeep = false;/);
  assert.match(src, /Both open Finder once: Safari can’t open files again by itself\./);
  assert.ok(!/resumeOther|Other clips<\/button>/.test(src));
});

// LOCAL-CHANGES 291: a shoot picked up again lands on Skim, not on Export, with a note that offers Export in one click.
test('a shoot picked up again on Export lands on Skim and offers Export; the app\'s ⌘R keeps Export', () => {
  const a = page(['F0001', 'F0002', 'F0003'], {marks:{F0001:'keep', F0002:'keep', F0003:'maybe'}, step:'export'}), kept = a.keepTake();
  const b = page(['F0001', 'F0002', 'F0003']); b.kept = JSON.parse(kept); b.keepApply();   // Safari's Resume (no app store)
  assert.equal(b.state.step, 'skim'); assert.equal(b.state.exAsk, true);
  const say = new Function('return function ' + extractMethod(src, 'exAskSay', 'exAskSay() {'))();
  assert.equal(say.call(b), 'You’d marked 2 clips to keep · you were on Export');
  const c = page(['F0001', 'F0002', 'F0003']); c.hostStore = () => ({}); c.kept = {...JSON.parse(kept), offered:true}; c.keepApply();   // the app's last shoot
  assert.equal(c.state.step, 'skim'); assert.equal(c.state.exAsk, true);
  const r = page(['F0001', 'F0002', 'F0003']); r.hostStore = () => ({}); r.kept = JSON.parse(kept); r.keepApply();   // ⌘R in the app
  assert.equal(r.state.step, 'export'); assert.ok(!r.state.exAsk);
  assert.match(src, /setStep\(s, own\) \{ if \(s !== 'import' && !this\.hasShoot\(\)\) s = 'import'; if \(s === 'export' && own !== true && this\.outGo\(\)\) return; if \(this\.state\.exAsk && s !== 'skim'\) this\.setState\(\{exAsk:false\}\);/);
});

test('a lane’s song travels whole: sound-track’s fields come back, nothing else', () => {
  const V = [{id:'L1', name:'A', song:{name:'B', sha:'9f2c', off:0.25, gain:-3, junk:{x:1}}, layers:[], shots:[{sid:'s0', id:'F1', a:0, b:2}]}];
  const out = Component.cutOut(V, id => 'K' + id), back = Component.cutIn(JSON.parse(JSON.stringify(out)), k => k.slice(1));
  assert.deepEqual(back[0].song, {name:'B', sha:'9f2c', off:0.25, gain:-3});
  assert.deepEqual(Component.songIn('B'), {name:'B'}); assert.equal(Component.songIn(null), null);
});

// On and off (2026-12-07): a shot taken off a lane waits on the lane's shelf and comes back in the film's order
test('a shot off and back on: its place, in any order, and the shelf rides with the kept lane', () => {
  const st = n => new Function('return function ' + extractMethod(src, n, 'static ' + n + '(').replace(/^static /, ''))();
  globalThis.Component.cutMerge = st('cutMerge'); const cutOff = st('cutOff'), cutOn = st('cutOn'), cutMiss = st('cutMiss');
  const L = [1, 2, 3, 4].map(i => ({sid:'s' + i, id:'c' + i, a:0, b:2 + i})), ids = x => x.shots.map(y => y.id).join(' ');
  let r = cutOff(L, [], 1); assert.equal(ids(r), 'c1 c3 c4'); assert.deepEqual(r.off.map(o => [o.id, o.at, o.pre.join()]), [['c2', 1, 's1']]);
  assert.equal(L.length, 4, 'the list given is left alone');
  let r2 = cutOff(r.shots, r.off, 0); assert.equal(ids(r2), 'c3 c4'); assert.equal(r2.off.length, 2);
  // c2 first, then c1 — and the other way round: the film as it was either way
  let a = cutOn(r2.shots, r2.off, 0); assert.equal(ids(a), 'c2 c3 c4'); a = cutOn(a.shots, a.off, 0); assert.equal(ids(a), 'c1 c2 c3 c4'); assert.equal(a.off.length, 0);
  let b = cutOn(r2.shots, r2.off, 1); assert.equal(ids(b), 'c1 c3 c4'); b = cutOn(b.shots, b.off, 0); assert.equal(ids(b), 'c1 c2 c3 c4');
  assert.ok(!('at' in a.shots[1]) && !('pre' in a.shots[1]), 'back on the lane it is a plain shot');
  // the last of three, with the one before it off too
  let c = cutOff(L, [], 3); c = cutOff(c.shots, c.off, 2); let d = cutOn(c.shots, c.off, 0); assert.equal(ids(d), 'c1 c2 c4'); d = cutOn(d.shots, d.off, 0); assert.equal(ids(d), 'c1 c2 c3 c4');
  assert.equal(cutOff(L, [], 9), null); assert.equal(cutOn(L, [], 0), null);
  // three off one after another from the front, each with its predecessors already on the shelf, back from the front
  let g = {shots:[2, 1, 3, 4].map(i => ({sid:'s' + i, id:'c' + i, a:0, b:2})), off:[]}; for (let n = 0; n < 3; n++) g = cutOff(g.shots, g.off, 0);
  assert.equal(ids(g), 'c4'); for (let n = 0; n < 3; n++) g = cutOn(g.shots, g.off, 0); assert.equal(ids(g), 'c2 c1 c3 c4');
  // every order of taking three off and putting them back gives the film back
  const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  for (const offOrder of perms) for (const onOrder of perms) {
    let h = {shots:L.map(x => ({...x})), off:[]}; const want = ['c1', 'c2', 'c3'];
    for (const w of offOrder) h = cutOff(h.shots, h.off, h.shots.findIndex(x => x.id === want[w]));
    for (const w of onOrder) h = cutOn(h.shots, h.off, h.off.findIndex(x => x.id === want[w]));
    assert.equal(ids(h), 'c1 c2 c3 c4', 'off ' + offOrder + ' on ' + onOrder);
  }
  // without sids (an old lane): the index it had
  const N = [1, 2, 3].map(i => ({id:'c' + i, a:0, b:2})); let e = cutOff(N, [], 2); e = cutOn(e.shots, e.off, 0); assert.equal(ids(e), 'c1 c2 c3');
  // kept and read back, by clip key
  const V = [{id:'L1', name:'A', song:null, layers:[], shots:r.shots, off:r.off}], key = id => 'K' + id, back = k => k.slice(1);
  const out = Component.cutOut(V, key); assert.deepEqual(out[0].off.map(o => [o.k, o.sid, o.at, o.pre]), [['Kc2', 's2', 1, ['s1']]]);
  const inn = Component.cutIn(JSON.parse(JSON.stringify(out)), back); assert.deepEqual(inn[0].off.map(o => [o.id, o.sid, o.pre]), [['c2', 's2', ['s1']]]);
  assert.ok(!('off' in Component.cutOut([{id:'L2', name:'B', shots:L}], key)[0]), 'a lane with nothing off keeps no shelf');
  // selected in Picks, not in this film: neither played nor on the shelf
  const P = [{id:'c1', a:0, len:3}, {id:'c2', a:0, len:4}, {id:'c9', a:1, len:2}, {id:'c3', a:20, len:2}];
  assert.deepEqual(cutMiss(P, {shots:r.shots, off:r.off}).map(p => p.id + '@' + p.a), ['c9@1', 'c3@20']);
});
